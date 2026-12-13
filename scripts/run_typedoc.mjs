import { Minimatch } from 'minimatch';
import * as td from 'typedoc';

if (typeof Minimatch.prototype.matchOne !== 'function') {
  Minimatch.prototype.matchOne = function matchOne(file, _pattern, partial = false) {
    const target = Array.isArray(file) ? file.join('/') : String(file);
    return this.match(target, partial);
  };
}

const app = await td.Application.bootstrapWithPlugins({}, [
  new td.ArgumentsReader(0),
  new td.TypeDocReader(),
  new td.PackageJsonReader(),
  new td.TSConfigReader(),
  new td.ArgumentsReader(300).ignoreErrors(),
]);

const project = await app.convert();
if (!project) {
  process.exit(3);
}
await app.generateOutputs(project);
if (app.logger.hasErrors()) {
  process.exit(4);
}
