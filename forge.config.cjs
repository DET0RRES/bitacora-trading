const typescript = {
  test: /\.tsx?$/,
  exclude: /node_modules/,
  use: {
    loader: 'ts-loader',
    options: { transpileOnly: true, compilerOptions: { noEmit: false, allowImportingTsExtensions: false } },
  },
};

module.exports = {
  packagerConfig: {
    asar: true,
    name: 'Bitacora Trading',
    executableName: 'BitacoraTrading',
    icon: 'assets/bitacora',
    appBundleId: 'local.bitacora.trading',
    extendInfo: {
      NSMicrophoneUsageDescription: 'Graba notas de voz que se guardan en tu diario de trading.',
    },
    ...(process.platform === 'darwin' ? { osxSign: {
      identity: '-',
      identityValidation: false,
      hardenedRuntime: false,
      preAutoEntitlements: false,
      preEmbedProvisioningProfile: false,
      continueOnError: false,
    } } : {}),
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: { name: 'BitacoraTrading', setupExe: 'Bitacora-Trading-Setup.exe', setupIcon: 'assets/bitacora.ico' },
    },
    { name: '@electron-forge/maker-dmg', platforms: ['darwin'], config: { format: 'UDZO' } },
  ],
  plugins: [{
    name: '@electron-forge/plugin-webpack',
    config: {
      devServer: { host: '127.0.0.1', client: false, hot: false, webSocketServer: false },
      mainConfig: {
        entry: './src/main.ts',
        module: { rules: [typescript] },
        resolve: { extensions: ['.ts', '.js'] },
      },
      devContentSecurityPolicy: "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self';",
      renderer: {
        config: {
          module: { rules: [typescript, { test: /\.css$/, use: ['style-loader', 'css-loader'] }] },
          resolve: { extensions: ['.tsx', '.ts', '.js'] },
        },
        entryPoints: [{
          name: 'main_window',
          html: './src/index.html',
          js: './src/renderer/index.tsx',
          preload: { js: './src/preload.ts' },
        }],
      },
    },
  }],
};
