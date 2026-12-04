const leave = { duration: "90ms", easing: "ease-in", fillMode: "both" };
const enter = { duration: "160ms", delay: "60ms", easing: "ease-out", fillMode: "both" };

export const FLOW_CONTENT_SHORT_SLIDE = {
  forwards: {
    old: { name: "flow-content-leave-to-left", ...leave },
    new: { name: "flow-content-enter-from-right", ...enter },
  },
  backwards: {
    old: { name: "flow-content-leave-to-right", ...leave },
    new: { name: "flow-content-enter-from-left", ...enter },
  },
};
