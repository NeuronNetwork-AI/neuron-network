export function listens<Type extends keyof HTMLElementEventMap>(
  type: Type,
  hear: (event: HTMLElementEventMap[Type]) => void,
) {
  return (element: HTMLElement | null) => {
    element?.addEventListener(type, hear);
    return () => element?.removeEventListener(type, hear);
  };
}
