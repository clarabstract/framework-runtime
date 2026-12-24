Feature: responses.unsupported-shapes-refused

A service whose generated response for some operation would hold a
shape that not every surface can carry faithfully refuses to start,
naming the operation and the field: a union or an interface other
than the payload's declared errors, a list of lists, a list whose
items may be null, or a field that takes arguments. So does a
service with any field that returns the schema's own query or
mutation type, since one document could then run several
operations.

Scenario Outline: refused shapes
Given a query whose response would hold <shape>
When the service starts
Then it refuses to start, naming the query and the field

Examples:
| shape                                          |
| a payer that is a Person or a Company          |
| a party typed by the interface Contact         |
| a grid typed [[Int!]!]!                        |
| tags typed [String]!                           |
| a notes field that takes a format argument     |

Scenario Outline: the schema's own root types
Given a query whose response would hold <shape>
When the service starts
Then it refuses to start, naming the type and the field

Examples:
| shape                          |
| a payload field typed Query    |
| a payload field typed Mutation |

Example: a refused shape behind a link is fine
Given a Booking whose room links to a Room entity
And Room has a union-typed field
When the service starts
Then it starts

Example: error unions are fine
Given a mutation whose payload's errors are NotFound or SlotTaken
When the service starts
Then it starts
