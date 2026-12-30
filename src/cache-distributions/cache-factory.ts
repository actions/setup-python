import PipCache from './pip-cache.js';
import PipenvCache from './pipenv-cache.js';
import PoetryCache from './poetry-cache.js';

export enum PackageManagers {
  Pip = 'pip',
  Pipenv = 'pipenv',
  Poetry = 'poetry'
}

export function getCacheDistributor(
  packageManager: string,
  pythonVersion: string,
  cacheDependencyPath: string | undefined,
  pythonExecutable?: string
) {
  switch (packageManager) {
    case PackageManagers.Pip:
      return new PipCache(pythonVersion, cacheDependencyPath, pythonExecutable);
    case PackageManagers.Pipenv:
      return new PipenvCache(pythonVersion, cacheDependencyPath);
    case PackageManagers.Poetry:
      return new PoetryCache(
        pythonVersion,
        cacheDependencyPath,
        undefined,
        pythonExecutable
      );
    default:
      throw new Error(`Caching for '${packageManager}' is not supported`);
  }
}
