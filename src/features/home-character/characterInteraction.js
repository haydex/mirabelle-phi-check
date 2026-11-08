export const DEFAULT_CHARACTER_VIEW = Object.freeze({
  yaw: -0.3,
  pitch: 0.04,
  zoom: 1,
});

export function constrainCharacterView(view) {
  return {
    yaw:
      ((((view.yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) -
      Math.PI,
    pitch: Math.max(-0.65, Math.min(0.65, view.pitch)),
    zoom: Math.max(0.7, Math.min(1.65, view.zoom)),
  };
}

export function characterKeyAction(key) {
  switch (key) {
    case "ArrowLeft":
      return { yaw: -0.15 };
    case "ArrowRight":
      return { yaw: 0.15 };
    case "ArrowUp":
      return { pitch: 0.1 };
    case "ArrowDown":
      return { pitch: -0.1 };
    case "+":
    case "=":
      return { zoom: 1.1 };
    case "-":
    case "_":
      return { zoom: 1 / 1.1 };
    case "Home":
    case "r":
    case "R":
      return "reset";
    case " ":
      return "rotate";
    default:
      return null;
  }
}

export function moveCharacterView(view, action) {
  if (action === "reset") return { ...DEFAULT_CHARACTER_VIEW };
  return constrainCharacterView({
    yaw: view.yaw + (action.yaw ?? 0),
    pitch: view.pitch + (action.pitch ?? 0),
    zoom: view.zoom * (action.zoom ?? 1),
  });
}
