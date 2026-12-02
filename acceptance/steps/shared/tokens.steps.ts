// Tokens listing several households: auth.caller-from-token and mcp.tool-per-operation.
import { Given } from '@cucumber/cucumber';
import type { FrameworkWorld } from '../../support/world.ts';

Given(/^a token listing households (\w) and (\w), with (\w) as the default$/, async function (this: FrameworkWorld, h: string, g: string, d: string) {
  this.token = await this.tokenFor({ tenants: { [h]: this.plan.roles, [g]: this.plan.roles }, defaultTenant: d });
});

Given(/^a token listing households (\w) and (\w) and marking no default$/, async function (this: FrameworkWorld, h: string, g: string) {
  this.token = await this.tokenFor({ tenants: { [h]: this.plan.roles, [g]: this.plan.roles } });
});
