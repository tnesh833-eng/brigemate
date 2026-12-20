const { exec } = require('child_process');
exec('cd C:\\Users\\THARUNESH\\Downloads\\idea-bridge aii && npm run build', (error, stdout, stderr) => {
  if (error) {
    console.error('Build error:', error.message);
    return;
  }
  if (stderr) {
    console.error('Build stderr:', stderr);
    return;
  }
  console.log('Build stdout:', stdout.substring(0, 2000));
});