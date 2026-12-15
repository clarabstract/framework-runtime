import { ROLES } from '../../../support/cluster.ts';

export const TENANT = "current_setting('app.tenant_id')::uuid";

export function walledTable(name: string, columns: string, login: string, extra = ''): string {
  return `
CREATE TABLE ${name} (
  tenant_id uuid NOT NULL DEFAULT ${TENANT},
  id uuid NOT NULL,
  ${columns},
  PRIMARY KEY (tenant_id, id)${extra}
);
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${name} FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_wall ON ${name} AS RESTRICTIVE USING (tenant_id = ${TENANT});
CREATE POLICY anyone_inside ON ${name} USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON ${name} TO ${login};
`;
}

/** How the notes table differs from a correctly walled one. */
export interface NotesShape {
  enabled: boolean;
  forced: boolean;
  /** The policies, as CREATE POLICY bodies after `ON notes`. */
  policies: string[];
  primaryKey: string;
  uniqueTitle: string;
  listKey: string;
  tenantType: string;
  tenantDefault: string;
  before: string;
  inherits: string;
  listsExtra: string;
}

export const correctNotes = (): NotesShape => ({
  enabled: true,
  forced: true,
  policies: [`AS RESTRICTIVE USING (tenant_id = ${TENANT})`, 'USING (true)'],
  primaryKey: 'PRIMARY KEY (tenant_id, id)',
  uniqueTitle: 'CONSTRAINT notes_title_key UNIQUE (tenant_id, title)',
  listKey: 'CONSTRAINT notes_list_id_fkey FOREIGN KEY (tenant_id, list_id) REFERENCES lists (tenant_id, id)',
  tenantType: 'uuid',
  tenantDefault: TENANT,
  before: '',
  inherits: '',
  listsExtra: '',
});

export function tablesWith(shape: NotesShape): (login: string) => string {
  return (login) => `
${walledTable('items', 'title text NOT NULL', login, ',\n  CONSTRAINT items_title_key UNIQUE (tenant_id, title)')}
${walledTable('lists', 'name text NOT NULL', login, shape.listsExtra)}
${shape.before}
CREATE TABLE notes (
  tenant_id ${shape.tenantType} NOT NULL DEFAULT ${shape.tenantDefault},
  id uuid NOT NULL,
  title text NOT NULL,
  author_id uuid NOT NULL DEFAULT current_setting('app.user_id')::uuid,
  list_id uuid,
  ${shape.primaryKey},
  ${shape.uniqueTitle},
  ${shape.listKey}
)${shape.inherits};
${shape.enabled ? 'ALTER TABLE notes ENABLE ROW LEVEL SECURITY;' : ''}
${shape.forced ? 'ALTER TABLE notes FORCE ROW LEVEL SECURITY;' : ''}
${shape.policies.map((p, i) => `CREATE POLICY notes_policy_${i} ON notes ${p};`).join('\n')}
GRANT SELECT, INSERT, UPDATE, DELETE ON notes TO ${login};
`;
}

export const baseTables = tablesWith(correctNotes());

export const OWNER = ROLES.owner;
