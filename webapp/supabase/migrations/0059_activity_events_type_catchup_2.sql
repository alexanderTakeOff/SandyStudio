-- ──────────────────────────────────────────────────────────────────────────────
-- 0059_activity_events_type_catchup_2.sql
-- 2026-08-30 — Второй догон того же класса, что чинила 0035.
--
-- 0035 была написана ровно по этому дефекту: настройка сохранялась, а событие
-- аудита отвергалось CHECK-констрейнтом и молча терялось, потому что logEvent
-- глотает ошибку. Тогда добавили ОДНО недостающее значение — и класс остался
-- жив: любое новое имя события снова тихо пропадает.
--
-- Цена, замеренная 30.08: в activity_events НОЛЬ записей `episode_config_changed`
-- при 186 записях `episode_settings_changed`. То есть всё, что Директор задавал
-- СЛОВОМ через перо `set-episode` — потолок бюджета, утверждение бюджета,
-- провайдер, аспект, разрешение, тир, — не оставило следа вообще. Правка мышкой
-- аудируема, правка словом нет; закон Директора «то, что задано словом или
-- мышкой, должно быть в фокусе контроля» был выполнен ровно наполовину.
--
-- Список собран машинно: все литералы `event_type: '...'`, вставляемые в
-- activity_events по коду, минус уже разрешённые. Значения `message` и
-- `tool_call` в список НЕ входят намеренно — они пишутся в concierge_turns
-- через persistTurn, а не сюда.
--
-- Сам класс закрывается не здесь, а в lib/api/events.ts: логгер перестаёт
-- молчать при отказе вставки. Констрейнт догоняет прошлое, логгер ловит будущее.
-- ──────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.activity_events
  DROP CONSTRAINT IF EXISTS activity_events_type_valid;

ALTER TABLE public.activity_events
  ADD CONSTRAINT activity_events_type_valid CHECK (
    event_type IN (
      -- 0008 base
      'job_started','job_completed','job_failed',
      'asset_submitted','approval_requested','approval_granted',
      'revision_requested','asset_rejected',
      'budget_threshold_reached','publish_pending','published',
      'mode_changed','agent_prompt_updated','config_updated',
      -- 0009 / 0018 / 0019
      'governance_block',
      'agent_started','agent_progress','agent_completed',
      'asset_updated','manual_trigger','approval_revision','approval_rejected',
      'decision_requested','input_requested','blocker_raised',
      'canon_extension_proposed','canon_extension_resolved',
      -- 0029
      'episode_archived',
      -- 0032
      'plan_proposed','plan_approved','plan_revised','plan_rejected',
      'agent_question','agent_answered',
      'agent_failed',
      -- 0035
      'episode_settings_changed',
      'system_mode_change','governance_mode_change','storage_config_change',
      'provider_switched_global',
      'onboarding_advanced',
      'series_created','episode_created','episode_updated','pipeline_started',
      'plan_anchor_stale_block',
      'asset_created',
      'rule_proposal','rule_approved','rule_rejected',
      -- 0059: решение Директора, отданное СЛОВОМ через перо set-episode
      -- (потолок, утверждение бюджета, провайдер, аспект, разрешение, тир)
      'episode_config_changed',
      -- 0059: смена назначения провайдера через роуты /api/providers/*
      'provider_assignment_changed',
      -- 0059: события конвейера, эмитируемые раннерами и фабрикой
      'checker_fallback','anchor_intruder_flag','on_model_fail',
      'regen_cap_halt','regen_duplicate_skipped',
      -- 0059: осиротевший якорь плана при аппруве ассета
      'plan_anchor_orphaned',
      -- 0059 (02.09): жнец зависших заданий. Найден СТОРОЖЕМ типов, а не
      -- глазами — первый же его прогон показал имя, которое база отвергала
      -- молча, ровно как отвергала `episode_config_changed`.
      'jobs_reaped'
    )
  );
