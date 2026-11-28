Feature: values.wire-forms

IDs, dates, date-times and decimals each travel in one text form on
every surface. An ID is 26 lowercase Crockford base32 characters,
and uppercase is accepted on the way in. A date is YYYY-MM-DD, a
date-time is an RFC 3339 timestamp with an offset and comes back in
UTC, and a decimal is a plain decimal string with no exponent.
Anything malformed is refused as bad input, and a well-formed ID
that matches nothing is not found. New IDs sort in the order their
records were created.

Background:
Given an item with ID 01m71gwf76ejp9zprexytb7t17

Scenario Outline: IDs on the way in
When a caller looks up the item by <id>
Then the result is <outcome>

Examples:
| id                                   | outcome           |
| 01m71gwf76ejp9zprexytb7t17           | the item          |
| 01M71GWF76EJP9ZPREXYTB7T17           | the item          |
| 01m71gwf76ejp9zprexytb7t1            | bad input         |
| 81m71gwf76ejp9zprexytb7t17           | bad input         |
| 01m71gwf76ejp9zprexytb7tl7           | bad input         |
| 0190f5a2-3c4e-7d8a-9b1c-2d3e4f5a6b7c | bad input         |
| 01m71gwf76ejp9zprexytb7t18           | not found         |

Scenario Outline: IDs on the way out
When a caller gets the item over <surface>
Then its ID reads 01m71gwf76ejp9zprexytb7t17

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: creation order
When two items are created one after the other
Then the second one's ID sorts after the first one's

Scenario Outline: other values
When a caller sends <value> as a <type>
Then it <outcome>

Examples:
| type      | value                     | outcome                    |
| date      | 2026-11-26                | is stored as that date     |
| date      | 2026-02-30                | is refused as bad input    |
| date      | 26/11/2026                | is refused as bad input    |
| date-time | 2026-11-26T10:00:00+01:00 | reads 2026-11-26T09:00:00Z |
| date-time | 2026-11-26T10:00:00       | is refused as bad input    |
| decimal   | 12.50                     | reads 12.50                |
| decimal   | 1e3                       | is refused as bad input    |
| decimal   | 12,5                      | is refused as bad input    |
