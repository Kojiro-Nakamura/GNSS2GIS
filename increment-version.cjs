const fs = require('fs');

if (process.env.CI) {
    console.log('Skipping version increment in CI environment');
    process.exit(0);
}

let pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (pkg.version === '0.0.0') {
    pkg.version = '1.0.0';
}
let [major, minor, patch] = pkg.version.split('.').map(Number);

patch++;
if (patch >= 10) {
    patch = 0;
    minor++;
}
if (minor >= 10) {
    minor = 0;
    major++;
}

const newVersion = `${major}.${minor}.${patch}`;
pkg.version = newVersion;
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2));

// index.html title
let indexHtml = fs.readFileSync('index.html', 'utf8');
indexHtml = indexHtml.replace(/<title>[\s\S]*?<\/title>/, `<title>GNSStoGIS v${newVersion}</title>`);
// index.html version badge
indexHtml = indexHtml.replace(/<span id="appVersion" class="version-badge">v[\s\S]*?<\/span>/, `<span id="appVersion" class="version-badge">v${newVersion}</span>`);
fs.writeFileSync('index.html', indexHtml);

console.log(`Version incremented to v${newVersion}`);
