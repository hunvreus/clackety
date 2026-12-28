// Silent scheduling probe. No input monitoring, recording, or device changes.
import AudioToolbox
import Foundation

func check(_ status: OSStatus) {
    precondition(status == noErr, "Core Audio status \(status)")
}

struct Observation {
    var callback: UInt64 = 0
    var output: UInt64 = 0
    var frames: UInt32 = 0
}

// Only the active renderer writes here. Read after synchronous teardown.
final class Trace {
    let events = UnsafeMutablePointer<Observation>.allocate(capacity: 16384)
    var count = 0
    var errors = 0
    init() { events.initialize(repeating: Observation(), count: 16384) }
    deinit { events.deallocate() }
    func record(_ callback: UInt64, _ output: UInt64, _ frames: UInt32) {
        guard count < 16384 else { errors += 1; return }
        events[count] = Observation(callback: callback, output: output, frames: frames)
        count += 1
    }

    func report(_ name: String) {
        // Uniform hypothetical arrivals, scheduled at the next callback.
        let ms = AudioGetHostClockFrequency() / 1000
        var samples = [Double]()
        guard count > 30 else { print(name, "insufficient timestamps", count, errors); return }
        var arrival = Double(events[20].callback)
        for i in 21..<count {
            let event = events[i]
            while arrival < Double(event.callback) {
                samples.append((Double(event.output) - arrival) / ms)
                arrival += ms * 0.1
            }
        }
        samples.sort()
        guard !samples.isEmpty else { return }
        print(name, events[21].frames, "frames,", count, "callbacks,", errors, "errors",
              String(format: "p50 %.2f ms, p95 %.2f ms", samples[samples.count/2], samples[samples.count*95/100]))
    }
}

func direct() -> Double {
    var desc = AudioComponentDescription(componentType: kAudioUnitType_Output,
        componentSubType: kAudioUnitSubType_DefaultOutput, componentManufacturer: kAudioUnitManufacturer_Apple,
        componentFlags: 0, componentFlagsMask: 0)
    let component = AudioComponentFindNext(nil, &desc)!
    var instance: AudioUnit?
    check(AudioComponentInstanceNew(component, &instance))
    let unit = instance!
    var format = AudioStreamBasicDescription()
    var size = UInt32(MemoryLayout.size(ofValue: format))
    check(AudioUnitGetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 0, &format, &size))
    print("Output sample rate", format.mSampleRate)
    var client = AudioStreamBasicDescription()
    check(AudioUnitGetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &client, &size))
    client.mSampleRate = format.mSampleRate
    check(AudioUnitSetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &client, size))
    let trace = Trace()
    var callback = AURenderCallbackStruct(inputProc: { ref, flags, stamp, _, frames, buffers in
        let now = AudioGetCurrentHostTime()
        let trace = Unmanaged<Trace>.fromOpaque(ref).takeUnretainedValue()
        if stamp.pointee.mFlags.contains(.hostTimeValid) {
            trace.record(now, stamp.pointee.mHostTime, frames)
        } else { trace.errors += 1 }
        if let buffers {
            for b in UnsafeMutableAudioBufferListPointer(buffers) {
                if let data = b.mData { memset(data, 0, Int(b.mDataByteSize)) }
            }
        }
        flags.pointee.insert(.unitRenderAction_OutputIsSilence)
        return noErr
    }, inputProcRefCon: Unmanaged.passUnretained(trace).toOpaque())
    check(AudioUnitSetProperty(unit, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input,
                               0, &callback, UInt32(MemoryLayout.size(ofValue: callback))))
    check(AudioUnitInitialize(unit))
    check(AudioOutputUnitStart(unit))
    sleep(3)
    check(AudioOutputUnitStop(unit))
    check(AudioUnitUninitialize(unit))
    check(AudioComponentInstanceDispose(unit))
    trace.report("DefaultOutput")
    return format.mSampleRate
}

func queued(_ rate: Double) {
    let trace = Trace()
    var queue: AudioQueueRef?
    var format = AudioStreamBasicDescription(mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
        mFormatFlags: kAudioFormatFlagsNativeFloatPacked, mBytesPerPacket: 8, mFramesPerPacket: 1,
        mBytesPerFrame: 8, mChannelsPerFrame: 2, mBitsPerChannel: 32, mReserved: 0)
    check(AudioQueueNewOutput(&format, { ref, queue, buffer in
        let now = AudioGetCurrentHostTime()
        let trace = Unmanaged<Trace>.fromOpaque(ref!).takeUnretainedValue()
        var start = AudioTimeStamp()
        let status = AudioQueueEnqueueBufferWithParameters(queue, buffer, 0, nil, 0, 0, 0, nil, nil, &start)
        // Stop returns all three outstanding buffers, without scheduling them.
        if status == kAudioQueueErr_EnqueueDuringReset || status == kAudioQueueErr_InvalidRunState { return }
        if status == noErr && start.mFlags.contains(.hostTimeValid) {
            trace.record(now, start.mHostTime, buffer.pointee.mAudioDataByteSize / 8)
        } else { trace.errors += 1 }
    }, Unmanaged.passUnretained(trace).toOpaque(), nil, nil, 0, &queue))
    let q = queue!
    for _ in 0..<3 {
        var buffer: AudioQueueBufferRef?
        check(AudioQueueAllocateBuffer(q, 256 * 8, &buffer))
        buffer!.pointee.mAudioDataByteSize = 256 * 8
        memset(buffer!.pointee.mAudioData, 0, 256 * 8)
        check(AudioQueueEnqueueBuffer(q, buffer!, 0, nil))
    }
    check(AudioQueueStart(q, nil))
    sleep(3)
    check(AudioQueueStop(q, true))
    check(AudioQueueDispose(q, true))
    trace.report("AudioQueue x3")
}

queued(direct())
