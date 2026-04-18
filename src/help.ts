export function printHelp(): void {
	process.stdout.write(`poststack — command-line interface for the PostStack Email API

USAGE
  poststack <command> [options]

COMMANDS
  configure                          Set or update API key + base URL
  send --to <email> --subject <text> --html <body> [--from <email>]
                                     Send a single email
  domains list                       List sending domains
  domains verify <id>                Trigger DNS verification for a domain
  domains create --name <hostname>   Add a new sending domain
  contacts list [--limit <n>]        List contacts
  contacts create --email <email> [--name <name>]
                                     Create a contact
  templates list                     List templates
  api-keys list                      List API keys (without the secret)
  api-keys create --name <name>      Create a new API key (secret printed once)

GLOBAL OPTIONS
  --json                             Output JSON instead of a table
  -h, --help                         Show this help
  -v, --version                      Show CLI version

ENVIRONMENT
  POSTSTACK_API_KEY                  Overrides the configured API key

EXAMPLES
  poststack configure
  poststack send --to ada@example.com --subject "Hello" --html "<p>Hi!</p>" --from no-reply@yourdomain.com
  poststack domains list --json
  poststack contacts create --email ada@example.com --name "Ada Lovelace"
`);
}
