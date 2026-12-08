import { useEffect, useState } from 'react'

import { webGpuAvailable } from '@/features/ai/browser-onnx'

/** Whether this browser can run the AI tools on WebGPU; undefined until it is known. */
export function useWebGpu(): boolean | undefined {
  const [available, setAvailable] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    let current = true
    void webGpuAvailable().then((answer) => {
      if (current) setAvailable(answer)
    })
    return () => {
      current = false
    }
  }, [])
  return available
}
