const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const page=fs.readFileSync('app/page.tsx','utf8');
test('PWA chat uses a 30-row initial page and 30-row scroll requests',()=>{
 assert.match(page,/const historyPageSize=isNativeMediaRuntime\(\)\?200:30/);
 assert.match(page,/const scrollPageSize=isNativeMediaRuntime\(\)\?120:30/);
 assert.match(page,/\.limit\(historyPageSize-unreadBeforeSize\)/);
});
test('PWA reconciles less frequently on healthy realtime and backs off on errors',()=>{
 assert.match(page,/historyRealtime\?30000:5000/);
 assert.match(page,/Math\.min\(60000,3000\*\*?2\*\*historyFailures\)/);
 assert.match(page,/window\.removeEventListener\('online',onVisible\)/);
});
