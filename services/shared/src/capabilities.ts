export type Role = 'PILOT' | 'OBSERVER' | 'INSPECTOR' | 'ADMIN';

export interface OrgCapabilities {
  fpvRacing: boolean;
  fleetGcs: boolean;
  instructorLive: boolean;
  auditHashChain: boolean;
  orgAdmin: boolean;
}

export type Action =
  | 'ring1:fly'
  | 'fpvRacing:read'
  | 'fpvRacing:write'
  | 'fleetGcs:read'
  | 'fleetGcs:own'
  | 'fleetGcs:fleet'
  | 'instructorLive'
  | 'auditHashChain'
  | 'orgAdmin';

export function canPerform(
  role: Role,
  capabilities: OrgCapabilities,
  action: Action,
): boolean {
  switch (action) {
    case 'ring1:fly':
      return role === 'PILOT' || role === 'ADMIN';

    case 'fpvRacing:read':
      return capabilities.fpvRacing;

    case 'fpvRacing:write':
      return capabilities.fpvRacing && (role === 'PILOT' || role === 'ADMIN');

    case 'fleetGcs:read':
      return capabilities.fleetGcs;

    case 'fleetGcs:own':
      return capabilities.fleetGcs && (role === 'PILOT' || role === 'ADMIN');

    case 'fleetGcs:fleet':
      return capabilities.fleetGcs && role === 'ADMIN';

    case 'instructorLive':
      return capabilities.instructorLive && role === 'ADMIN';

    case 'auditHashChain':
      return (
        capabilities.auditHashChain &&
        (role === 'INSPECTOR' || role === 'ADMIN')
      );

    case 'orgAdmin':
      return capabilities.orgAdmin && role === 'ADMIN';
  }
}
