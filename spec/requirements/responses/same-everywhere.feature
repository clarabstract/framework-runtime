Feature: responses.same-everywhere

REST, JSON-RPC, Connect and the generated MCP tools return the same
fields for an operation, chosen from the schema by one rule.
Scalars and enums are included, and so are value types, in full.
An entity the operation returns, directly or inside its payload,
page or error, is included in full. A link from that entity to
another entity is that entity's ID, and a list of links is a list
of IDs. Over Connect each of those IDs sits in a message of its
own, so the contract can later grow without breaking; everywhere
else it is the bare ID. Fields that take arguments are left out.

Background:
Given the entity specs make Booking, Room and Guest entities
And Money a value type
And a Booking with a start, a price in Money, one room, two guests
And a notes field that takes a format argument

Scenario Outline: one booking, four surfaces
When a caller gets the booking over <surface>
Then the response has the booking's ID, start and status
And its price with both amount and currency
And its room as the room's ID
And its guests as a list of two guest IDs
And no notes

Examples:
| surface  |
| REST     |
| JSON-RPC |
| Connect  |
| MCP      |

Example: an entity inside an error comes in full
Given a declared error that carries the conflicting booking
When a call over REST ends in that error
Then the error holds the conflicting booking's fields
And its room as an ID

Example: a page of entities
When a caller lists bookings over REST
Then each booking on the page comes in full, with its room as an ID

Scenario Outline: the form of a link
When a caller gets the booking over <surface>
Then its room is <form>

Examples:
| surface  | form                                   |
| REST     | the room's ID as a string              |
| JSON-RPC | the room's ID as a string              |
| MCP      | the room's ID as a string              |
| Connect  | a message whose only field is that ID  |
