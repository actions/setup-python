import * as glob from '@actions/glob';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

import CacheDistributor from './cache-distributor.js';

class PipenvCache extends CacheDistributor {
  constructor(
    private pythonVersion: string,
    protected patterns: string = '**/Pipfile.lock'
  ) {
    super('pipenv', patterns);
  }

  protected async getCacheGlobalDirectories() {
    const inProject = process.env.PIPENV_VENV_IN_PROJECT || '';
    if (['1', 'true', 'yes', 'on'].includes(inProject.toLowerCase())) {
      if (process.env.PIPENV_PIPFILE) {
        return [
          path.resolve(path.dirname(process.env.PIPENV_PIPFILE), '.venv')
        ];
      }

      const globber = await glob.create(this.patterns, {
        followSymbolicLinks: false
      });
      const paths = new Set<string>();
      for await (const file of globber.globGenerator()) {
        const dir = path.dirname(file);
        if (
          path.basename(file) === 'Pipfile.lock' ||
          fs.existsSync(path.join(dir, 'Pipfile'))
        ) {
          paths.add(path.join(dir, '.venv'));
        }
      }
      return paths.size ? [...paths].sort() : [path.resolve('.venv')];
    }

    if (process.env.WORKON_HOME) {
      const workonHome = process.env.WORKON_HOME.replace(
        /\$\{(\w+)\}|\$(\w+)/g,
        (match, braced, bare) => process.env[braced || bare] ?? match
      );
      return [
        path.resolve(workonHome.replace(/^~(?=[/\\]|$)/, () => os.homedir()))
      ];
    }

    const defaultPath =
      process.platform === 'win32'
        ? '.virtualenvs'
        : '.local/share/virtualenvs';
    return [path.join(os.homedir(), defaultPath)];
  }

  protected async computeKeys() {
    const hash = await glob.hashFiles(this.patterns);
    const osSegment = await this.getLinuxInfoKeySegment();
    const primaryKey = `${this.CACHE_KEY_PREFIX}-${process.env['RUNNER_OS']}-${process.arch}${osSegment}-python-${this.pythonVersion}-${this.packageManager}-${hash}`;
    const restoreKey = undefined;
    return {
      primaryKey,
      restoreKey
    };
  }
}

export default PipenvCache;
