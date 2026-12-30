import type { PermissionService, PersistenceFinding } from './types.js';

export type Severity = 'red' | 'yellow' | 'dim';

export interface PermissionMeta {
  label: string;
  risk: string;
  severity: Severity;
  scope: 'user' | 'system';
  power: number;
}

export const PERMISSION_META: Record<PermissionService, PermissionMeta> = {
  fullDiskAccess: {
    label: 'Full Disk Access',
    risk: 'can read every file you own',
    severity: 'red',
    scope: 'system',
    power: 100,
  },
  screenRecording: {
    label: 'Screen Recording',
    risk: 'can see everything on your screen',
    severity: 'red',
    scope: 'system',
    power: 80,
  },
  accessibility: {
    label: 'Accessibility',
    risk: 'can control your mouse and keyboard',
    severity: 'red',
    scope: 'system',
    power: 70,
  },
  inputMonitoring: {
    label: 'Input Monitoring',
    risk: 'can log your keystrokes and mouse input',
    severity: 'red',
    scope: 'system',
    power: 60,
  },
  automation: {
    label: 'Automation',
    risk: 'can control other apps on your Mac',
    severity: 'red',
    scope: 'user',
    power: 40,
  },
  camera: {
    label: 'Camera',
    risk: 'can see you through your camera',
    severity: 'yellow',
    scope: 'user',
    power: 30,
  },
  microphone: {
    label: 'Microphone',
    risk: 'can hear you whenever it runs',
    severity: 'yellow',
    scope: 'user',
    power: 25,
  },
};

export interface PersistenceMeta {
  label: string;
  risk: string;
  severity: Severity;
  power: number;
}

export function persistenceMeta(finding: PersistenceFinding): PersistenceMeta {
  switch (finding.kind) {
    case 'launch-daemon':
      return {
        label: 'Background daemon',
        risk: 'runs at system startup, even before anyone logs in',
        severity: 'yellow',
        power: 20,
      };
    case 'launch-agent':
      return {
        label: 'Login item',
        risk: 'starts at login and runs in the background',
        severity: 'yellow',
        power: 15,
      };
    case 'login-item':
      return {
        label: 'Bundled login helper',
        risk: 'bundles a helper that can start at login',
        severity: 'dim',
        power: 2,
      };
    case 'helper':
      return {
        label: 'Bundled helper',
        risk: 'bundles a helper that can run in the background',
        severity: 'dim',
        power: 2,
      };
  }
}
