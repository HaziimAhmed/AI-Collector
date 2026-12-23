// The ONLY text that may ever be sent to a search service: these exact lines,
// listed for each made-up brief. They are general topics, with nothing taken from
// a brief. No agent can add or change one. Changing this list needs the owner's
// approval.

const list = (...queries) => Object.freeze(queries);

export const APPROVED_QUERIES = Object.freeze({
  'brief-a.json': list(
    'how small businesses collect enquiries with online forms',
    'common questions shoppers ask before buying a new gadget',
    'consumer protection basics for online advertising claims',
    'how to test two advertising messages fairly',
  ),
  'brief-b.json': list(
    'how small lesson providers get sign-ups through messaging',
    'common questions people ask before subscribing to lessons',
    'consumer protection basics for online advertising claims',
    'how to test two advertising messages fairly',
  ),
  'brief-c.json': list(
    'how small shops get first orders through messaging',
    'common reasons people give plants as gifts',
    'advertising rules about health claims for plants',
    'limits on advertising aimed at pregnancy or health',
  ),
});

export const isApprovedQuery = (query) =>
  Object.values(APPROVED_QUERIES).some((queries) => queries.includes(query));
