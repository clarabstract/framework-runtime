Feature: graphql.registered-documents-only

In production, the GraphQL surface runs only the documents
registered with the service, looked up by their ID, and refuses any
other document, introspection included. While the admin page is on,
the one document generated for each operation is registered too, and
nothing else is. In development it runs any document. A service that
doesn't say which mode it runs in runs in production mode.

Background:
Given a service with one registered document, listItems

Scenario Outline: what runs where
Given the service runs in <mode>
When a caller sends <request>
Then the call <outcome>

Examples:
| mode        | request                     | outcome             |
| production  | listItems by its ID         | runs                |
| production  | listItems as query text     | is refused          |
| production  | an unknown document ID      | is refused          |
| production  | an introspection query      | is refused          |
| development | any query text              | runs                |
| no mode set | any query text              | is refused          |

Scenario Outline: the admin page's documents
Given the service runs in production
And its admin page is <page>
When a caller sends the generated document of addItem by its ID
Then the call <outcome>

Examples:
| page | outcome    |
| on   | runs       |
| off  | is refused |

Example: the admin page opens no other way in
Given the service runs in production with its admin page on
When a caller sends addItem in a document of their own
Then the call is refused
