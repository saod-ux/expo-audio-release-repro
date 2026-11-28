// iOS 27 requires scene lifecycle for apps linked with the iOS 27 SDK (Apple TN3187).
// Use Expo 57's own scene delegate/window/event forwarding; no second React root or custom lifecycle.
const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');
const { isDeepStrictEqual } = require('node:util');

const marker = '// Scene lifecycle (Apple TN3187), required on iOS 27.';
const legacyWindow = /#if os\(iOS\) \|\| os\(tvOS\)\n    window = UIWindow\(frame: UIScreen\.main\.bounds\)\n    factory\.startReactNative\(\n      withModuleName: "main",\n      in: window,\n      launchOptions: launchOptions\)\n#endif/;
const sceneConfiguration = `  ${marker}
  public func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
    configuration.delegateClass = ExpoAppSceneDelegate.self
    return configuration
  }

`;

function adoptSceneLifecycle(contents) {
  if (contents.includes(marker)) {
    if (!contents.includes('class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {') ||
        !contents.includes(sceneConfiguration) || contents.includes('window = UIWindow(') ||
        contents.includes('factory.startReactNative(')) {
      throw new Error('Scene lifecycle is partially applied; inspect the generated AppDelegate.');
    }
    return contents;
  }
  // Fail closed if Expo changes its template; never silently leave two window/bootstrap paths.
  const declaration = 'class AppDelegate: ExpoAppDelegate {';
  const linking = '  // Linking API';
  if (contents.split(declaration).length !== 2 || !legacyWindow.test(contents) ||
      contents.split(linking).length !== 2 ||
      contents.split('factory.startReactNative(').length !== 2 ||
      !contents.includes('reactNativeFactory = factory')) {
    throw new Error('Unsupported AppDelegate template; review scene migration before prebuilding.');
  }
  return contents.replace(declaration, 'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {')
    .replace(legacyWindow, '    // ExpoAppSceneDelegate creates the scene window and starts React Native.')
    .replace(linking, sceneConfiguration + linking);
}

function sceneManifest(existing) {
  const manifest = {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: {
      UIWindowSceneSessionRoleApplication: [{
        UISceneConfigurationName: 'Default',
        UISceneDelegateClassName: 'EXExpoAppSceneDelegate',
      }],
    },
  };
  // Expo's plist parser returns dictionaries with null prototypes. Compare plist values, not prototypes.
  if (existing && !isDeepStrictEqual(JSON.parse(JSON.stringify(existing)), manifest)) {
    throw new Error('Existing scene configuration conflicts.');
  }
  return manifest;
}

function withSceneLifecycle(config) {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = sceneManifest(mod.modResults.UIApplicationSceneManifest);
    return mod;
  });
  return withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== 'swift') throw new Error('Scene lifecycle requires the Expo Swift AppDelegate.');
    mod.modResults.contents = adoptSceneLifecycle(mod.modResults.contents);
    return mod;
  });
}

module.exports = withSceneLifecycle;
module.exports.adoptSceneLifecycle = adoptSceneLifecycle;
module.exports.sceneManifest = sceneManifest;
