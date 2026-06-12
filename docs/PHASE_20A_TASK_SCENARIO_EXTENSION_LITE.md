# Phase 20A Task Scenario Extension Lite

## Goal

Phase 20A adds a lightweight Scenario Protocol Layer for Hermes Task Protocol.
It lets different business scenarios register, load, match, validate, and enrich a task draft through one common scenario shape.

This phase does not add real execution capability.

## Scenario Protocol Layer

Scenario Protocol is a business semantics extension for Task Protocol.
It does not replace Task Protocol. It adds structured business meaning to a task so later Plan or DAG builders can understand the domain, family, and specific scenario before execution planning.

Scenario Protocol is upstream input for Plan / DAG Builder. It does not define execution steps directly.

## Scenario Fields

- `scenario_group`: optional future-ready grouping field. Phase 20A reserves it but does not use it for routing.
- `scenario_domain`: required business domain. This is the first routing field in Phase 20A.
- `scenario_family`: required business family inside a domain. This is the second routing field in Phase 20A.
- `scenario_type`: required concrete scenario. This is the third routing field in Phase 20A.

Example:

```json
{
  "scenario_group": null,
  "scenario_domain": "commerce_ad",
  "scenario_family": "product_image",
  "scenario_type": "product_replacement"
}
```

## Why scenario_group Is Reserved

`scenario_group` is reserved for future cross-domain grouping, organization policy, or portfolio routing.
Phase 20A keeps it optional and does not use it for matcher or loader routing.
The active route key is:

```text
scenario_domain / scenario_family / scenario_type
```

## Why commerce_ad Is a Domain

`commerce_ad` is a business domain, not a visual capability.
It can contain product images, ad videos, batch assets, brand consistency workflows, product pages, and future scenario families.

Correct:

```text
commerce_ad / product_image / product_replacement
```

Avoid:

```text
visual_generation / commerce_ad / product_replacement
```

The domain should describe the business area. The family and type then describe the production class and concrete task.

## Current Scenario Protocols

Phase 20A registers these seven protocols:

- `commerce_ad / product_image / product_replacement`
- `commerce_ad / product_image / single_product_ad_image`
- `commerce_ad / ad_video / ecommerce_video_prompt`
- `game_asset / concept_art / character_concept_image`
- `self_media / cover_asset / cover_image_generation`
- `data_analysis / business_report / weekly_sales_analysis`
- `customer_support / after_sales / refund_request_handling`

## Lite Implementation

Phase 20A includes:

- scenario extension schema
- scenario protocol fixtures
- Scenario Registry Lite
- Scenario Matcher Lite
- Scenario Loader
- Scenario Enricher
- scenario validation
- enriched task artifact
- match report
- registry report
- check and test scripts

## Output Artifacts

Phase 20A writes:

- `runtime/phase_20a_enriched_task.json`
- `runtime/phase_20a_scenario_match_report.json`
- `runtime/phase_20a_scenario_registry_report.json`

The enriched task keeps existing task protocol semantics and adds `scenario` as an extension object.
The default approval state remains `waiting_approval`.

## Boundaries

This phase does not implement:

- real Provider calls
- real Feishu callback
- image upload
- real image generation
- batch execution
- video execution
- fallback provider
- Provider / Skill / Adapter architecture changes
- workflow engine main process changes
- Console UI changes
- database storage
- RAG
- complex LLM classification
- business admin UI

## Future Phases

Future phases can use this scenario layer as input for:

- Plan / DAG Builder
- scenario-specific prompt builders
- scenario-specific validation
- scenario-aware Manual Gate preview
- multi-business workflow orchestration

Those capabilities should be validated in separate phases.
