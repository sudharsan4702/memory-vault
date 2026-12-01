import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve as pathResolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.tsx') &&
      !specifier.endsWith('.js') &&
      !specifier.endsWith('.mjs') &&
      context.parentURL
    ) {
      const parentDir = dirname(fileURLToPath(context.parentURL));
      const tsCandidate = pathResolve(parentDir, `${specifier}.ts`);
      if (existsSync(tsCandidate)) {
        return nextResolve(pathToFileURL(tsCandidate).href, context);
      }
      const indexCandidate = pathResolve(parentDir, specifier, 'index.ts');
      if (existsSync(indexCandidate)) {
        return nextResolve(pathToFileURL(indexCandidate).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
