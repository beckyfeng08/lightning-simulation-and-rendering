/**
 * Asserts `condition` is true. Otherwise, throws an `Error` with the provided message.
 */
export function assert(
    condition: boolean,
    msg?: string | (() => string)
  ): asserts condition {
    if (!condition) {
      throw new Error(msg && (typeof msg === 'string' ? msg : msg()));
    }
  }

/** If the argument is an Error, throw it. Otherwise, pass it back. */
export function assertOK<T>(value: Error | T): T {
if (value instanceof Error) {
    throw value;
}
return value;
}

/**
 * Assert this code is unreachable. Unconditionally throws an `Error`.
 */
export function unreachable(msg?: string): never {
throw new Error(msg);
}

// call this directly after pass end() is called
export async function resolveTiming(encoder : GPUCommandEncoder, querySet : GPUQuerySet, resolveBuffer : GPUBuffer, resultBuffer : GPUBuffer) {
    encoder.resolveQuerySet(querySet, 0, querySet.count, resolveBuffer, 0);
    encoder.copyBufferToBuffer(resolveBuffer, 0, resultBuffer, 0, resultBuffer.size);
}
// call this directly after submit() is called
export async function getTimeResult(resultBuffer : GPUBuffer) {
    let gpuTime = 0.0;
    let returnVal : Number;
    if(resultBuffer.mapState === 'unmapped') {
        await resultBuffer.mapAsync(GPUMapMode.READ);
        const times = new BigUint64Array(resultBuffer.getMappedRange());
        gpuTime = Number(times[1] - times[0]);
        returnVal = new Number(gpuTime);
        
        resultBuffer.unmap();
        return returnVal;
    }
    return 0.0;
}

export function  convertNanoSecondsToMilliseconds(newGPUTime : number) {
    return newGPUTime * 0.000001;
}

export function  getAverageTime(currentAverage : number, currentNumPasses: number, newGPUTime : number) {
    return (currentAverage*currentNumPasses + convertNanoSecondsToMilliseconds(newGPUTime))/(currentNumPasses+1);
}


export function  makeQuerySet(device : GPUDevice) {
    return device.createQuerySet({
        type: 'timestamp',
        count: 2,
    });
}
export function  makeResolveBuffer(device : GPUDevice) {
    return device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC
    });
}
export function  makeResultBuffer(device : GPUDevice) {
    return device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });
}