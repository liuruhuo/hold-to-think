importScripts('usage.js');

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// A single service worker serializes updates from simultaneously sending tabs.
let writes = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith('https://chatgpt.com/') || (sender.frameId ?? 0) !== 0) return;
  if (message?.type !== 'htt-sent' && message?.type !== 'htt-usage-page') return;
  const usage = HoldToThinkUsage;
  writes = writes.catch(() => {}).then(async () => {
    if (message.type === 'htt-usage-page') {
      if (!Number.isSafeInteger(message.at) || Math.abs(Date.now()-message.at) > usage.minute) return;
      const saved = await chrome.storage.local.get(Object.values(usage.keys));
      const updates = {};
      for (const [id,key] of Object.entries(usage.keys)) {
        const reading = usage.fromPage(saved[key],message.readings?.[id],message.at,id);
        if (reading) updates[key] = reading;
      }
      if (Object.keys(updates).length) await chrome.storage.local.set(updates);
      return;
    }
    const saved = await chrome.storage.local.get(usage.activityKey);
    await chrome.storage.local.set({[usage.activityKey]:usage.addSend(saved[usage.activityKey])});
  });
  writes.then(() => respond(true), () => respond(false));
  return true;
});
