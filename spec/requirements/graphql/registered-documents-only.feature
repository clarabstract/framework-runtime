Feature: graphql.registered-documents-only

In production, the GraphQL surface runs only the documents
registered with the service, looked up by their ID, and refuses any
other document, introspection included. In development it runs any
document. A service that doesn't say which mode it runs in runs in
production mode.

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
