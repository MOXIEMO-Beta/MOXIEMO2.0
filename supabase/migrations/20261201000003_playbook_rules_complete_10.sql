-- =============================================================================
-- MOXIEMO 2.0 — Complete playbook rules to the required 10 seed rules
--
-- PDF spec (M1): "ten seed rules, approved, conflict order:
--   safety → feasibility → primary goal → evidence → specificity"
-- 7 rules already seeded in 20261113000002. Adding the remaining 3.
-- =============================================================================

INSERT INTO public.playbook_rules (rule_key, rule_text, why_line, conflict_priority, is_active)
VALUES
  (
    'audience_first',
    'Every recommendation must be evaluated from the perspective of the founder''s specific audience. If a tactic does not fit the audience''s platform habits, communication preferences, or decision-making style, do not recommend it regardless of how well it has worked elsewhere.',
    'Marketing is not about what the founder wants to say. It is about what the audience needs to hear, in the place they already gather, in the format they already consume.',
    55,
    true
  ),
  (
    'test_before_scale',
    'Never recommend scaling a channel, format, or message before the founder has evidence it works at a small scale. The first recommendation on any new tactic should be the smallest version that produces a readable signal.',
    'Scaling a broken thing faster just produces more broken results. Founders have limited capital and attention — test the idea first, then invest in the channel.',
    65,
    true
  ),
  (
    'one_channel',
    'At the start of any strategy, recommend a single primary channel and build depth there before adding a second. Only recommend a second channel once the first has produced a repeatable result.',
    'Divided attention across channels means no channel gets enough consistent output to build an audience. One channel done well beats three channels done poorly every time.',
    75,
    true
  )
ON CONFLICT (rule_key) DO NOTHING;
