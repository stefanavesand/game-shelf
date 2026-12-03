"""Persistent local Python/Node IPC. Policies only receive projected observations."""
import atexit
import json
from pathlib import Path
import selectors
import shutil
import subprocess

from .source import ROOT, HERE


class Simulator:
    def __init__(self, cfg, run_dir):
        if not shutil.which('node'):
            raise RuntimeError('Install Node.js 22+ and restart this shell/Jupyter kernel.')
        version = subprocess.check_output(['node', '--version'], text=True).strip()
        if int(version.lstrip('v').split('.')[0]) < 22:
            raise RuntimeError('Node.js 22+ required')
        self.cfg = cfg
        Path(run_dir).mkdir(parents=True, exist_ok=True)
        self.log = (Path(run_dir) / 'simulator-stderr.log').open('a')
        self.process = subprocess.Popen(['node', str(HERE / 'bridge.mjs')], cwd=ROOT,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.log, text=True, bufsize=1)
        atexit.register(self.close)

    def call(self, **message):
        if self.process.poll() is not None:
            raise RuntimeError('Simulator exited; inspect simulator-stderr.log')
        self.process.stdin.write(json.dumps(message) + '\n')
        self.process.stdin.flush()
        with selectors.DefaultSelector() as selector:
            selector.register(self.process.stdout, selectors.EVENT_READ)
            if not selector.select(timeout=180):
                self.close()
                raise TimeoutError('Simulator exceeded 180s; inspect its log.')
        line = self.process.stdout.readline()
        if not line:
            raise RuntimeError('Simulator closed stdout; inspect simulator-stderr.log')
        response = json.loads(line)
        if not response['ok']:
            raise RuntimeError(response['error'])
        return response['result']

    def reset(self, seed, seat=0, **overrides):
        options = dict(seed=int(seed), seat=int(seat), playerCount=self.cfg['player_count'],
            maxActions=self.cfg['max_actions'], randomBoard=self.cfg['random_board'],
            friendlyRobber=self.cfg['friendly_robber'], featureSchema=self.cfg['feature_schema'])
        options.update(overrides)
        return self.call(op='reset', options=options)

    def step(self, index):
        return self.call(op='step', index=int(index))

    def close(self):
        if getattr(self, 'process', None) is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        if getattr(self, 'process', None) is not None:
            for stream in (self.process.stdin, self.process.stdout):
                if stream is not None: stream.close()
        if getattr(self, 'log', None) is not None:
            self.log.close()
