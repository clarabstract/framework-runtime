Feature: connect.served-three-ways

Every operation is a Connect method that can be called over the
Connect protocol with JSON or binary messages, over gRPC and over
gRPC-Web. A query can also be called with a GET, whose answer only
the caller's own cache may keep, and a mutation can't. A method
returns the same data the operation gives on the other surfaces,
and its response message is the operation's result itself, not a
message wrapping it. A field or argument the schema lets be null
keeps null apart from its zero value.

Scenario Outline: one query, every protocol
When a caller lists items over <protocol>
Then they get the same items, fields and IDs as over REST

Examples:
| protocol             |
| Connect with JSON    |
| Connect with binary  |
| gRPC                 |
| gRPC-Web             |
| Connect with GET     |

Example: no wrapper around the result
Given a query returning a page with items and a next cursor
When a caller calls its method
Then the response message's own fields are items and next

Scenario Outline: null is not zero
Given a query with an optional first argument and a nullable next
When a caller lists items over <protocol> with first left out
Then the page holds the default number of items, not none
And on the last page next is unset, not an empty string

Examples:
| protocol            |
| Connect with binary |
| gRPC                |

Example: a GET's answer is for its caller alone
When a caller in household A lists items over Connect with GET
Then the answer forbids shared caches from storing it

Example: no GET for a mutation
When a caller sends a GET for a method that adds an item
Then the call is refused
And no item is added
