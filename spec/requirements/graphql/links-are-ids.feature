Feature: graphql.links-are-ids

Over GraphQL a link from one entity to another gives only the linked
entity's ID, as it does on every other surface. A document that
selects any other field of a linked entity is refused as bad input
before any of it runs, and a service given such a document to
register refuses to start. A handler may return a link as the bare
ID or as the whole linked entity; the caller gets the ID either way.

Example: a link's ID
Given a note linked to a tag
When a caller sends a document that reads the note's tag ID
Then they get the tag's ID

Example: past the ID
Given a note linked to a tag
When a caller sends a document that reads the note's tag name
Then the call is refused as bad input
And no operation runs

Example: past the ID through a fragment
Given a note linked to a tag
When a caller sends a document whose fragment reads the tag's name
Then the call is refused as bad input

Example: a registered document that reads past the ID
Given a registered document that reads a note's tag name
When the service starts
Then it refuses to start, naming the document and the field

Scenario Outline: a handler returns a link either way
Given a handler that returns a note's tag as <form>
When a caller reads the note over <surface>
Then the note's tag is the tag's ID

Examples:
| form           | surface  |
| the bare ID    | GraphQL  |
| the whole tag  | GraphQL  |
| the bare ID    | REST     |
| the whole tag  | REST     |
| the bare ID    | Connect  |
| the whole tag  | MCP      |

Example: an entity the operation returns is still whole
When a caller sends a document that reads a note's own text and ID
Then they get both
