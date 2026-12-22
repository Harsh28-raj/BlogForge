# Contributing

Bug reports, fixes and ideas are welcome.

## Before you write code

- For a bug, open an issue with the steps to reproduce it. If the fix is small, send it directly.
- For a new feature, open an issue first so we can agree on the shape.
- For a security problem, follow [SECURITY.md](docs/SECURITY.md#report-a-problem). Do not open a public issue.

## Make the change

1. Fork the repository and create a branch from `main`, such as `fix/export-filename`.
2. Set up with `scripts\dev.ps1` on Windows or `make setup` elsewhere. [DEVELOPMENT.md](docs/DEVELOPMENT.md) has the details.
3. Make one change per pull request, with tests.
4. If the change affects what passes between the two apps, edit [API.md](docs/API.md) first, then both apps.
5. If it affects the interface, follow [DESIGN.md](docs/DESIGN.md).
6. Run the checks listed in [DEVELOPMENT.md](docs/DEVELOPMENT.md#checks). CI runs the same ones.

You do not need API keys. Demo mode and the tests cover the whole path.

## Commits and pull requests

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat(backend): add Mistral as a text provider`. Common types are `feat`, `fix`, `docs`, `test`, `refactor`, `build`, `ci` and `chore`.

In the pull request say what changed, why, and how you checked it. Include screenshots for visual changes. Add a line to the Unreleased section of [CHANGELOG.md](CHANGELOG.md) if a user or an operator would notice the change.

Never commit API keys or `.env` files. If a key was pushed, revoke it. Deleting the commit is not enough.
