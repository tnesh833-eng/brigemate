const fs=require('fs');
let s=fs.readFileSync('server.ts','utf8');
const old = "    const systemPrompt = `You are ${assistantName} ??" an advanced all-in-one AI assistant (like a mini ChatGPT Astra) for ideabridge-mate (founded by Tharunesh Sakthikumar), combining deep research, coding, voice automation, and project mentorship.";
if(!s.includes(old)){ console.log('NOT FOUND'); process.exit(2); }
