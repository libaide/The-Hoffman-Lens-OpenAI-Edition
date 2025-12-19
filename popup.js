// 1. Listen for the "Done" signal from content.js
chrome.runtime.onMessage.addListener((message) => {
  if (message.action === "decoding_complete") {
    const status = document.getElementById('status');
    status.innerText = "REALITY DECODED.";
    status.style.color = "#00ff00"; // Green text
  }
});

document.getElementById('revealBtn').addEventListener('click', async () => {
  const apiKey = document.getElementById('apiKey').value;
  const status = document.getElementById('status');

  if (!apiKey) {
    status.textContent = "Error: Key required.";
    return;
  }

  // Save the key
  chrome.storage.local.set({ openaiKey: apiKey });
  
  // 2. Change text to DECODING
  status.textContent = "DECODING SIGNAL...";
  status.style.color = "white";

  // Get current tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Inject script
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['content.js']
  });
});