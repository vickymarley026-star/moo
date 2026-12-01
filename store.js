// Persistent key/value storage (browser localStorage). Swap this file to change where drafts and settings live.
export const store = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k),
};
