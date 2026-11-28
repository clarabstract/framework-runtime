Feature: connect.stable-numbers

Each message field and each enum value keeps its number through
every schema change. A new one gets a number never used before in
its message or enum, and a removed one's number and name are
reserved in the contract itself. Building again from an unchanged
schema leaves the protobuf contract and its lock file unchanged,
byte for byte.

Background:
Given a contract built from a schema whose item has id, title, kind

Example: an added field
When a status field is added to the item and the contract rebuilt
Then id, title and kind keep their numbers
And status gets a number none of them had

Example: a removed field
When kind is removed and the contract rebuilt
Then kind's number and name are reserved in the item message

Example: a rename is a removal and an addition
When title is renamed to name and the contract rebuilt
Then name gets a new number
And title's number and name are reserved

Example: reordering changes nothing
When the item's fields are reordered in the schema
Then the rebuilt contract and lock file are unchanged

Example: nothing changed
When the contract is rebuilt from the same schema
Then the contract and the lock file are byte for byte the same

Example: enum values keep their numbers
Given an enum with the values NEW, SEARCHING and OBTAINED
When ARCHIVED is inserted before SEARCHING and the contract rebuilt
Then NEW, SEARCHING and OBTAINED keep their numbers
And ARCHIVED gets a number none of them had

Example: a removed enum value
When SEARCHING is removed from the enum and the contract rebuilt
Then its number and name are reserved in the enum
