import { spawn } from 'child_process';

const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new',
  '--remote-debugging-port=9222',
  '--window-size=390,844',
  'http://localhost:5173'
]);

setTimeout(async () => {
  try {
    const res = await fetch('http://127.0.0.1:9222/json');
    const tabs = await res.json();
    console.log('Tabs:', tabs.map(t => ({ title: t.title, url: t.url, ws: t.webSocketDebuggerUrl })));
    const target = tabs.find(t => t.url.includes('5173'));
    if (!target || !target.webSocketDebuggerUrl) {
      console.log('Target tab not found');
      chrome.kill();
      process.exit(1);
    }

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    ws.on('open', () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `
            (() => {
              const report = {
                windowWidth: window.innerWidth,
                bodyScrollWidth: document.body.scrollWidth,
                docScrollWidth: document.documentElement.scrollWidth,
                wideElements: []
              };
              document.querySelectorAll('*').forEach(el => {
                const r = el.getBoundingClientRect();
                if (r.right > window.innerWidth + 1) {
                  report.wideElements.push({
                    tag: el.tagName,
                    classes: el.className,
                    right: Math.round(r.right),
                    width: Math.round(r.width),
                    text: (el.innerText || '').slice(0, 30)
                  });
                }
              });
              return report;
            })()
          `,
          returnByValue: true
        }
      }));
    });

    ws.on('message', (msg) => {
      const data = JSON.parse(msg.toString());
      if (data.id === 1) {
        console.log('LAYOUT EVALUATION RESULT:', JSON.stringify(data.result.value, null, 2));
        chrome.kill();
        process.exit(0);
      }
    });
  } catch (err) {
    console.error('Error:', err);
    chrome.kill();
    process.exit(1);
  }
}, 2000);
