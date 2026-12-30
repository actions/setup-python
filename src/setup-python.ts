import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as io from '@actions/io';
import * as finder from './find-python.js';
import * as finderPyPy from './find-pypy.js';
import * as finderGraalPy from './find-graalpy.js';
import {isMirrorCustomized} from './install-python.js';
import * as path from 'path';
import * as os from 'os';
import {fileURLToPath} from 'url';
import fs from 'fs';
import {getCacheDistributor} from './cache-distributions/cache-factory.js';
import {
  isCacheFeatureAvailable,
  logWarning,
  IS_MAC,
  getVersionInputFromFile,
  getVersionsInputFromPlainFile
} from './utils.js';

function isPyPyVersion(versionSpec: string) {
  return versionSpec.startsWith('pypy');
}

function isGraalPyVersion(versionSpec: string) {
  return versionSpec.startsWith('graalpy');
}

// `mirror` only redirects CPython distributions. PyPy and GraalPy resolve from
// downloads.python.org and the GitHub releases API respectively, so warn rather
// than let the input look like it applied. Only warns when the user actually
// set a custom mirror: action.yml gives `mirror` a default, so a plain
// getInput() check would fire on every pypy-*/graalpy-* run.
function warnIfMirrorUnsupported(versionSpec: string) {
  if (!isMirrorCustomized()) {
    return;
  }
  const implementation = isPyPyVersion(versionSpec) ? 'PyPy' : 'GraalPy';
  core.warning(
    `The 'mirror' input only applies to CPython distributions and is ignored for ${implementation} ('${versionSpec}'), which is downloaded from its own upstream source.`
  );
}

async function cacheDependencies(
  cache: string,
  pythonVersion: string,
  pythonExecutable?: string
) {
  const cacheDependencyPath =
    core.getInput('cache-dependency-path') || undefined;
  const cacheDistributor = getCacheDistributor(
    cache,
    pythonVersion,
    cacheDependencyPath,
    pythonExecutable
  );
  await cacheDistributor.restoreCache();
}

async function findPathPython(): Promise<string> {
  for (const python of ['python', 'python3']) {
    if (await io.which(python)) {
      return python;
    }
  }
  throw new Error(
    "Dependency caching needs 'python' or 'python3' on PATH. Install Python first or set the 'python-version' input."
  );
}

async function getPathPythonVersion(
  python: string,
  cache: string
): Promise<string> {
  // Node and the Python on PATH can have different architectures.
  const script = [
    'import hashlib, os, platform, struct, sys, sysconfig',
    'implementation = sys.implementation',
    "abi = sysconfig.get_config_var('SOABI') or sysconfig.get_platform()",
    "gil = 't' if sysconfig.get_config_var('Py_GIL_DISABLED') else 'gil'",
    'identity = (platform.python_version(), implementation.name, ' +
      "'.'.join(map(str, implementation.version)), platform.machine(), " +
      "str(struct.calcsize('P') * 8), abi, gil)",
    // Cached virtual environments can link to the executable by absolute path.
    "identity += (hashlib.sha256(os.fsencode(os.path.normcase(sys.executable))).hexdigest()[:16],) if sys.argv[1] in ('poetry', 'pipenv') else ()",
    "print('-'.join(identity))"
  ].join('; ');
  let stdout: string;
  try {
    ({stdout} = await exec.getExecOutput(
      python,
      ['-I', '-S', '-c', script, cache],
      {silent: true}
    ));
  } catch (error) {
    throw new Error(
      `Could not run '${python}' on PATH for dependency caching. Check the executable or set the 'python-version' input.`,
      {cause: error}
    );
  }

  const version = stdout.trim();
  if (!/^\d+\.\d+\.\d+[a-zA-Z0-9._+-]{0,120}$/.test(version)) {
    throw new Error(`Could not determine the version of '${python}' on PATH.`);
  }
  // This identity describes the runner's Python, not an action-managed install.
  return `path-${version}`;
}

function resolveVersionInputFromDefaultFile(): string[] {
  const couples: [string, (versionFile: string) => string[]][] = [
    ['.python-version', getVersionsInputFromPlainFile]
  ];
  for (const [versionFile, _fn] of couples) {
    logWarning(
      `Neither 'python-version' nor 'python-version-file' inputs were supplied. Attempting to find '${versionFile}' file.`
    );
    if (fs.existsSync(versionFile)) {
      return _fn(versionFile);
    } else {
      logWarning(`${versionFile} doesn't exist.`);
    }
  }
  return [];
}

function resolveVersionInput() {
  let versions = core.getMultilineInput('python-version');
  const versionFile = core.getInput('python-version-file');

  if (versions.length) {
    if (versionFile) {
      core.warning(
        'Both python-version and python-version-file inputs are specified, only python-version will be used.'
      );
    }
  } else {
    if (versionFile) {
      if (!fs.existsSync(versionFile)) {
        throw new Error(
          `The specified python version file at: ${versionFile} doesn't exist.`
        );
      }
      versions = getVersionInputFromFile(versionFile);
    } else {
      versions = resolveVersionInputFromDefaultFile();
    }
  }

  return versions;
}

async function run() {
  if (IS_MAC) {
    process.env['AGENT_TOOLSDIRECTORY'] = '/Users/runner/hostedtoolcache';
  }

  if (process.env.AGENT_TOOLSDIRECTORY?.trim()) {
    process.env['RUNNER_TOOL_CACHE'] = process.env['AGENT_TOOLSDIRECTORY'];
  }

  core.debug(
    `Python is expected to be installed into ${process.env['RUNNER_TOOL_CACHE']}`
  );
  try {
    const versions = resolveVersionInput();
    const checkLatest = core.getBooleanInput('check-latest');
    const allowPreReleases = core.getBooleanInput('allow-prereleases');
    const freethreaded = core.getBooleanInput('freethreaded');

    if (versions.length) {
      let pythonVersion = '';
      const arch: string = core.getInput('architecture') || os.arch();
      const updateEnvironment = core.getBooleanInput('update-environment');
      core.startGroup('Installed versions');
      for (const version of versions) {
        if (isPyPyVersion(version)) {
          warnIfMirrorUnsupported(version);
          const installed = await finderPyPy.findPyPyVersion(
            version,
            arch,
            updateEnvironment,
            checkLatest,
            allowPreReleases
          );
          pythonVersion = `${installed.resolvedPyPyVersion}-${installed.resolvedPythonVersion}`;
          core.info(
            `Successfully set up PyPy ${installed.resolvedPyPyVersion} with Python (${installed.resolvedPythonVersion})`
          );
        } else if (isGraalPyVersion(version)) {
          warnIfMirrorUnsupported(version);
          const installed = await finderGraalPy.findGraalPyVersion(
            version,
            arch,
            updateEnvironment,
            checkLatest,
            allowPreReleases
          );
          pythonVersion = `${installed}`;
          core.info(`Successfully set up GraalPy ${installed}`);
        } else {
          if (version.startsWith('2')) {
            core.warning(
              'The support for python 2.7 was removed on June 19, 2023. Related issue: https://github.com/actions/setup-python/issues/672'
            );
          }
          const installed = await finder.useCpythonVersion(
            version,
            arch,
            updateEnvironment,
            checkLatest,
            allowPreReleases,
            freethreaded
          );
          pythonVersion = installed.version;
          core.info(`Successfully set up ${installed.impl} (${pythonVersion})`);
        }
      }
      core.endGroup();
      const cache = core.getInput('cache');
      if (cache && isCacheFeatureAvailable()) {
        await cacheDependencies(cache, pythonVersion);
      }
    } else {
      core.warning(
        'The `python-version` input is not set.  The version of Python currently in `PATH` will be used.'
      );
      const cache = core.getInput('cache');
      if (cache && isCacheFeatureAvailable()) {
        const python = await findPathPython();
        await cacheDependencies(
          cache,
          await getPathPythonVersion(python, cache),
          python
        );
      }
    }
    const matchersPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../..',
      '.github'
    );
    core.info(`##[add-matcher]${path.join(matchersPath, 'python.json')}`);
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}

run();
