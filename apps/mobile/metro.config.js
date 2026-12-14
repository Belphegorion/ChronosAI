const { getDefaultConfig } = require('expo/metro-config');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = __dirname;
const config = getDefaultConfig(projectRoot);

// Support TypeScript ESM relative '.js' specifiers inside workspace packages (e.g. @chronosai/shared-types)
const originalResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js') &&
    context.originModulePath &&
    !context.originModulePath.includes(`${path.sep}node_modules${path.sep}`)
  ) {
    const originDir = path.dirname(context.originModulePath);
    const exactJsPath = path.resolve(originDir, moduleName);
    if (!fs.existsSync(exactJsPath)) {
      const tsCandidate = exactJsPath.replace(/\.js$/, '.ts');
      const tsxCandidate = exactJsPath.replace(/\.js$/, '.tsx');
      const resolvedModuleName = fs.existsSync(tsCandidate)
        ? moduleName.replace(/\.js$/, '.ts')
        : fs.existsSync(tsxCandidate)
          ? moduleName.replace(/\.js$/, '.tsx')
          : moduleName;
      if (resolvedModuleName !== moduleName) {
        return (originalResolveRequest || context.resolveRequest)(
          context,
          resolvedModuleName,
          platform
        );
      }
    }
  }
  return (originalResolveRequest || context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
