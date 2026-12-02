Feature: graphql.one-operation-per-document

A document runs exactly one operation. One that names more than one
root field, the same field under several aliases included, is
refused as bad input before any of it runs, and a service given
such a document to register refuses to start. So is a document too
large or too deeply nested to check.

Example: one field runs
When a caller sends a document that adds one note
Then the note is added

Example: one field under an alias runs
When a caller sends a document that adds one note as first
Then the note is added

Example: two mutations in one document
When a caller sends a document that adds a note and removes another
Then the call is refused as bad input
And no note was added or removed

Example: one field under many aliases
When a caller sends a document that adds a note under 200 aliases
Then the call is refused as bad input
And no note was added
And no transaction was opened

Example: a query and its neighbour
When a caller sends a document that lists notes and lists tags
Then the call is refused as bad input

Example: spread across fragments
When a caller sends a document whose two root fields sit in a fragment
Then the call is refused as bad input

Scenario Outline: a document too big to check
When a caller sends a document <shape>
Then the call is refused as bad input
And no transaction was opened

Examples:
| shape                              |
| of 20,000 fields                   |
| of fragments nested 3,000 deep     |

Example: a registered document with two fields
Given a registered document that lists notes and lists tags
When the service starts
Then it refuses to start, naming the document
