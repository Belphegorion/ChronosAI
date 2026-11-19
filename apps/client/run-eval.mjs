import { spawn } from 'child_process';
import http from 'http';

const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new',
  '--user-data-dir=C:\\Users\\atlas\\AppData\\Local\\Temp\\chrome-test-profile',
  '--remote-debugging-port=9222',
  '--window-size=390,844',
  'http://localhost:5173'
]);

// Wait 2.5s for Chrome to launch
setTimeout(() => {
  http.get('http://127.0.0.1:9222/json', (res) => {
    let body = '';
    res.on('data', c => body += c);
    res.on('end', () => {
      try {
        const tabs = JSON.parse(body);
        const target = tabs.find(t => t.url && t.url.includes('5173'));
        if (!target) {
          console.log('No 5173 tab found among:', tabs);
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
                  const items = [];
                  document.querySelectorAll('*').forEach(el => {
                    if (el.scrollWidth > 390 || el.offsetWidth > 390) {
                      items.push({
                        tag: el.tagName,
                        id: el.id,
                        className: el.className ? el.className.toString().slice(0, 40) : '',
                        scrollWidth: el.scrollWidth,
                        offsetWidth: el.offsetWidth,
                        text: (el.innerText || '').slice(0, 25)
                      });
                    }
                  });
                  return items;
                })()
              `,
              returnByValue: true
            }
          }));
        });
        
        ws.on('message', (data) => {
          const resp = JSON.parse(data.toString());
          if (resp.id === 1) {
            console.log('WIDE_ELEMENTS_COUNT:', resp.result.value.length);
            console.log('WIDE_ELEMENTS:', JSON.stringify(resp.result.value, null, 2));
            chrome.kill();
            process.exit(0);
          }
        });
      } catch (e) {
        console.error('Parse error:', e);
        chrome.kill();
        process.exit(1);
      }
    });
  }).on('error', (err) => {
    console.error('HTTP error:', err);
    chrome.kill();
    process.exit(1);
  });
}, 2500);
