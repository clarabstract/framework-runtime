import { When } from '@cucumber/cucumber';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { callItems } from '../../support/call-items.ts';

// auth.valid-token, mcp.login-discovery.
When('a caller with no token calls an operation over {surface}', async function (this: FrameworkWorld, surface: Surface) {
  if (surface !== 'GraphQL') {
    this.markCalls();
    await this.callOver(surface, 'items', {}, { token: null });
    return undefined;
  }
  await this.start();
  this.markCalls();
  await callItems(this, {});
  return undefined;
});

