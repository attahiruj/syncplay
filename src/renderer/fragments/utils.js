// Shared renderer utilities

export const $ = (q) => document.querySelector(q);

export const fmt = (ms) => new Date(ms).toISOString().substring(11, 19);

export function showButtonFeedback(buttonId) {
  const button = $(buttonId);
  if (button) {
    const originalTransform = button.style.transform;
    button.style.transform = "scale(0.95)";
    setTimeout(() => {
      button.style.transform = originalTransform;
    }, 150);
  }
}

// Ensure DOM paints before potentially blocking operations (e.g., native file dialogs)
export async function flushUiUpdates() {
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Wait for API to be available
export function waitForSyncPlayAPI() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const maxAttempts = 100; // 10 seconds total

    const checkAPI = () => {
      attempts++;
      if (window.syncplay) {
        console.log(
          "SyncPlay API is now available after",
          attempts,
          "attempts!"
        );
        resolve();
      } else {
        console.log("Waiting for SyncPlay API... attempt", attempts);
        if (attempts >= maxAttempts) {
          reject(
            new Error(
              "Timeout waiting for SyncPlay API after " + attempts + " attempts"
            )
          );
        } else {
          setTimeout(checkAPI, 100);
        }
      }
    };

    checkAPI();
  });
}
