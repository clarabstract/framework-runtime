Feature: connect.served-three-ways

Every operation is a Connect method that can be called over the
Connect protocol with JSON or binary messages, over gRPC and over
gRPC-Web. A query can also be called with a cacheable GET, and a
mutation can't. A method returns the same data the operation gives
on the other surfaces, and its response message is the operation's
result itself, not a message wrapping it.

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

Example: no GET for a mutation
When a caller sends a GET for a method that adds an item
Then it is refused
And no item is added
