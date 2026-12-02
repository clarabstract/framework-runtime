import { World, setWorldConstructor } from '@cucumber/cucumber';

export class FrameworkWorld extends World {}

setWorldConstructor(FrameworkWorld);
