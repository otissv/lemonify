/** What a progress label says while the AI model runs on the CPU because the graphics card had too little free memory (AI tools decision 49). */
export function onTheCpu(doing: string): string {
  return `${doing} on the CPU (not enough graphics memory)`
}
