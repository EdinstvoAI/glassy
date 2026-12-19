# Checky owner authorization smoke test

This documentation-only change verifies that Checky processes a newly opened pull request authored by `sharyzadizain`.

Expected behavior:
- Checky recognizes the repository owner even if GitHub reports `author_association: CONTRIBUTOR`.
- Checky responds in Russian.
- Checky classifies labels using only the pull request title, body, and diff.
- Subsequent comments do not trigger label classification.

No runtime code is changed.