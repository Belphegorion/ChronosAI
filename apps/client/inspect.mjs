import http from 'http';

// Test if Vite HTML has any hardcoded widths
const req = http.get('http://localhost:5173', (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => {
    console.log('HTML fetched, length:', data.length);
  });
});
