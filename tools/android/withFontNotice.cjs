const { copyFile, mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = config => withDangerousMod(config, ['android', async mod => {
  const { projectRoot, platformProjectRoot } = mod.modRequest;
  const licenses = join(platformProjectRoot, 'app', 'src', 'main', 'assets', 'licenses');
  await mkdir(licenses, { recursive: true });
  await copyFile(join(projectRoot, 'node_modules', '@expo-google-fonts', 'manrope', 'LICENSE_FONT'),
    join(licenses, 'Manrope-OFL.txt'));
  return mod;
}]);
