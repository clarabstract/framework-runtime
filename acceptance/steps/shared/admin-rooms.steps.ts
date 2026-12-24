import { Given } from '@cucumber/cucumber';
import { addRooms } from '../../support/admin/rooms.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// admin.records-by-label, author.entity-label
Given('rooms are labelled by their code and then their name', function (this: FrameworkWorld) {
  addRooms(this);
});
