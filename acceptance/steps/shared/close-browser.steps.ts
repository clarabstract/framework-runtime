// The browser is started by the first scenario that opens the admin page, in whichever area that is.
import { AfterAll } from '@cucumber/cucumber';
import { closeBrowser } from '../../support/admin/browser.ts';

AfterAll({ timeout: 60_000 }, closeBrowser);
