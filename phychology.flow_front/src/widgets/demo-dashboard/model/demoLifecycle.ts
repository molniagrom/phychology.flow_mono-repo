let loadedDemoReset:(()=>void)|undefined
/** The real workspace never imports the demonstration seed just to reset on logout. */
export function registerDemoReset(reset:()=>void){loadedDemoReset=reset}
export function resetMockTherapy(){loadedDemoReset?.()}