import {jest, beforeEach, afterEach, expect, it} from '@jest/globals';
import fs from 'fs';

const getInput = jest.fn<(name: string) => string>();
const getMultilineInput = jest.fn<() => string[]>();
const getExecOutput = jest.fn<typeof import('@actions/exec').getExecOutput>();
const which = jest.fn<typeof import('@actions/io').which>();
const isFeatureAvailable = jest.fn<() => boolean>();
const getCacheDistributor = jest.fn();
const restoreCache = jest.fn<() => Promise<void>>();
const useCpythonVersion =
  jest.fn<typeof import('../src/find-python.js').useCpythonVersion>();
const setFailed = jest.fn<(message: string) => void>();
const info = jest.fn<(message: string) => void>();

jest.unstable_mockModule('@actions/core', () => ({
  getInput,
  getMultilineInput,
  getBooleanInput: () => false,
  info,
  warning: jest.fn(),
  debug: jest.fn(),
  setFailed,
  startGroup: jest.fn(),
  endGroup: jest.fn()
}));
jest.unstable_mockModule('@actions/exec', () => ({getExecOutput}));
jest.unstable_mockModule('@actions/io', () => ({which}));
jest.unstable_mockModule('@actions/cache', () => ({isFeatureAvailable}));
jest.unstable_mockModule('../src/find-python.js', () => ({useCpythonVersion}));
jest.unstable_mockModule('../src/find-pypy.js', () => ({}));
jest.unstable_mockModule('../src/find-graalpy.js', () => ({}));
jest.unstable_mockModule('../src/install-python.js', () => ({
  isMirrorCustomized: () => false
}));
jest.unstable_mockModule('../src/cache-distributions/cache-factory.js', () => ({
  getCacheDistributor
}));

async function runAction() {
  const finished = new Promise<void>(resolve => {
    info.mockImplementation(message => {
      if (message.startsWith('##[add-matcher]')) {
        resolve();
      }
    });
    setFailed.mockImplementation(() => resolve());
  });
  await jest.isolateModulesAsync(async () => {
    await import('../src/setup-python.js');
    await finished;
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  const existsSync = fs.existsSync;
  jest
    .spyOn(fs, 'existsSync')
    .mockImplementation(path => path !== '.python-version' && existsSync(path));
  getInput.mockImplementation(name =>
    name === 'cache'
      ? 'pip'
      : name === 'cache-dependency-path'
        ? 'requirements.lock'
        : ''
  );
  getMultilineInput.mockReturnValue([]);
  which.mockImplementation(async name =>
    name === 'python' ? '/bin/python' : ''
  );
  getExecOutput.mockResolvedValue({
    stdout: '3.12.9-cpython-3.12.9.final.0-AMD64-64-cp312-win_amd64-gil\n',
    stderr: '',
    exitCode: 0
  });
  isFeatureAvailable.mockReturnValue(true);
  getCacheDistributor.mockReturnValue({restoreCache});
  useCpythonVersion.mockResolvedValue({impl: 'CPython', version: '3.14.1'});
});

afterEach(() => jest.restoreAllMocks());

it('restores dependencies using the Python on PATH without installing it', async () => {
  await runAction();

  expect(getExecOutput).toHaveBeenCalledWith(
    'python',
    expect.arrayContaining(['-I', '-S', '-c']),
    {silent: true}
  );
  expect(getCacheDistributor).toHaveBeenCalledWith(
    'pip',
    'path-3.12.9-cpython-3.12.9.final.0-AMD64-64-cp312-win_amd64-gil',
    'requirements.lock',
    'python'
  );
  expect(restoreCache).toHaveBeenCalledTimes(1);
  expect(which).toHaveBeenCalledTimes(1);
  expect(useCpythonVersion).not.toHaveBeenCalled();
  expect(setFailed).not.toHaveBeenCalled();
});

it('uses python3 for caching if python is not available', async () => {
  which.mockImplementation(async name =>
    name === 'python3' ? '/bin/python3' : ''
  );
  await runAction();

  expect(getExecOutput).toHaveBeenCalledWith(
    'python3',
    expect.arrayContaining(['-I', '-S', '-c']),
    {silent: true}
  );
  expect(getCacheDistributor).toHaveBeenCalledWith(
    'pip',
    expect.stringContaining('path-3.12.9'),
    'requirements.lock',
    'python3'
  );
  expect(setFailed).not.toHaveBeenCalled();
});

it('explains how to proceed when neither Python command is on PATH', async () => {
  which.mockResolvedValue('');
  await runAction();

  expect(setFailed).toHaveBeenCalledWith(
    expect.stringMatching(/python.*python3.*PATH.*python-version/)
  );
  expect(getExecOutput).not.toHaveBeenCalled();
  expect(restoreCache).not.toHaveBeenCalled();
});

it('explains how to proceed when the selected Python cannot be run', async () => {
  getExecOutput.mockRejectedValue(new Error('Executable not found'));
  await runAction();

  expect(setFailed).toHaveBeenCalledWith(
    expect.stringMatching(/python.*PATH.*python-version/)
  );
  expect(restoreCache).not.toHaveBeenCalled();
});

it('refuses an invalid version instead of restoring the cache', async () => {
  getExecOutput.mockResolvedValue({stdout: '\n', stderr: '', exitCode: 0});
  await runAction();

  expect(setFailed).toHaveBeenCalledWith(expect.stringContaining('version'));
  expect(restoreCache).not.toHaveBeenCalled();
});

it.each(['no cache requested', 'cache unavailable'])(
  'does not run Python when there is %s',
  async condition => {
    if (condition === 'no cache requested') {
      getInput.mockReturnValue('');
    } else {
      isFeatureAvailable.mockReturnValue(false);
    }
    await runAction();

    expect(getExecOutput).not.toHaveBeenCalled();
    expect(restoreCache).not.toHaveBeenCalled();
    expect(setFailed).not.toHaveBeenCalled();
  }
);

it('uses the installed version for an explicit version request', async () => {
  getMultilineInput.mockReturnValue(['3.14']);
  await runAction();

  expect(useCpythonVersion).toHaveBeenCalledTimes(1);
  expect(getExecOutput).not.toHaveBeenCalled();
  expect(getCacheDistributor).toHaveBeenCalledWith(
    'pip',
    '3.14.1',
    'requirements.lock',
    undefined
  );
  expect(restoreCache).toHaveBeenCalledTimes(1);
  expect(setFailed).not.toHaveBeenCalled();
});
