const START = -1.1;
const END = 1.6;
const SPEED = 0.75;
const REST_SECONDS = 5;

export function createPulse() {
  let at = END;
  let rested = 0;
  const fire = (): void => {
    if (at >= END) at = START;
  };
  const advance = (seconds: number): number => {
    if (at < END) {
      at += seconds * SPEED;
      rested = 0;
      return at;
    }
    rested += seconds;
    if (rested > REST_SECONDS) fire();
    return at;
  };
  return { fire, advance };
}
