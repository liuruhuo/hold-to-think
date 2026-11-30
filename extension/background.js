importScripts('usage.js');

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// A single service worker serializes updates from simultaneously sending tabs.
let writes = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'htt-sent' || sender.id !== chrome.runtime.id || !sender.url?.startsWith('https://chatgpt.com/')) return;
  const usage = HoldToThinkUsage;
  writes = writes.catch(() => {}).then(async () => {
    const saved = await chrome.storage.local.get(usage.activityKey);
    await chrome.storage.local.set({[usage.activityKey]:usage.addSend(saved[usage.activityKey])});
  });
  writes.then(() => respond(true), () => respond(false));
  return true;
});
