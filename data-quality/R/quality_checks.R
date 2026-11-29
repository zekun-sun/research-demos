# =============================================================================
# quality_checks.R
# Participant- and trial-level data-quality checks for an online
# change-detection (visual working memory) experiment.
#
# Every exclusion is explicit, parameterized, and logged, so the cleaned
# dataset can always be traced back to the raw data.
#
# Adapted from analysis code written with Alon Hafri (Johns Hopkins, 2021).
# =============================================================================

suppressPackageStartupMessages({
  library(dplyr)
  library(tidyr)
})

# Default criteria. These are set before looking at the outcome measures.
default_criteria <- list(
  fast_rt_ms        = 200,   # responses faster than this are implausible
  max_prop_fast     = 0.20,  # exclude a participant if > 20% of responses are fast
  min_accuracy      = 0.85,  # minimum accuracy on the easiest condition
  check_condition   = quote(load == 1),  # condition used for the accuracy check
  analysis_filter   = quote(load > 1)    # trials kept for the main analysis
)

# -----------------------------------------------------------------------------
# 1. Validate structure: fail loudly if the data are not what we expect.
# -----------------------------------------------------------------------------
validate_data <- function(data,
                          required = c("subjectID", "trialType", "load",
                                       "probeType", "acc", "rt")) {
  missing_cols <- setdiff(required, names(data))
  if (length(missing_cols) > 0) {
    stop("Missing required columns: ", paste(missing_cols, collapse = ", "))
  }
  problems <- list(
    acc_not_binary  = sum(!data$acc %in% c(0, 1)),
    rt_missing      = sum(is.na(data$rt)),
    rt_negative     = sum(data$rt < 0, na.rm = TRUE),
    duplicate_rows  = sum(duplicated(data))
  )
  bad <- unlist(problems)[unlist(problems) > 0]
  if (length(bad) > 0) {
    warning("Data validation issues: ",
            paste(names(bad), bad, sep = " = ", collapse = "; "))
  }
  invisible(problems)
}

# -----------------------------------------------------------------------------
# 2. Participant-level checks.
# -----------------------------------------------------------------------------
flag_participants <- function(data, criteria = default_criteria) {
  data %>%
    filter(!!criteria$check_condition) %>%
    group_by(subjectID) %>%
    summarise(
      n_check_trials = n(),
      mean_acc       = mean(acc),
      median_rt      = median(rt),
      prop_fast      = mean(rt < criteria$fast_rt_ms),
      .groups = "drop"
    ) %>%
    mutate(
      excl_low_accuracy = mean_acc < criteria$min_accuracy,
      excl_fast_rt      = prop_fast > criteria$max_prop_fast,
      exclude           = excl_low_accuracy | excl_fast_rt,
      reason = case_when(
        excl_low_accuracy & excl_fast_rt ~ "low accuracy + fast responding",
        excl_low_accuracy                ~ "low accuracy",
        excl_fast_rt                     ~ "fast responding",
        TRUE                             ~ NA_character_
      )
    )
}

# -----------------------------------------------------------------------------
# 3. Trial-level checks.
# -----------------------------------------------------------------------------
flag_trials <- function(data, criteria = default_criteria) {
  data %>%
    mutate(excl_trial_fast_rt = rt < criteria$fast_rt_ms)
}

# -----------------------------------------------------------------------------
# 4. Run the whole pipeline and keep an audit trail.
# -----------------------------------------------------------------------------
run_quality_pipeline <- function(raw, criteria = default_criteria) {
  validate_data(raw)

  test_trials  <- raw %>% filter(trialType == "test")
  participants <- flag_participants(test_trials, criteria)
  keep_ids     <- participants$subjectID[!participants$exclude]

  analysis_trials <- test_trials %>%
    filter(subjectID %in% keep_ids, !!criteria$analysis_filter) %>%
    flag_trials(criteria)

  clean <- analysis_trials %>% filter(!excl_trial_fast_rt)

  log <- tibble::tribble(
    ~step,                                   ~participants,                 ~trials,
    "Raw data",                              n_distinct(raw$subjectID),     nrow(raw),
    "Test trials only",                      n_distinct(test_trials$subjectID), nrow(test_trials),
    "After participant exclusions",          length(keep_ids),              nrow(analysis_trials),
    "After trial exclusions (final)",        n_distinct(clean$subjectID),   nrow(clean)
  )

  list(
    clean        = clean,
    participants = participants,
    log          = log,
    prop_trials_removed = mean(analysis_trials$excl_trial_fast_rt),
    criteria     = criteria
  )
}

# Save the audit trail next to the cleaned data.
write_quality_outputs <- function(result, out_dir) {
  dir.create(out_dir, showWarnings = FALSE, recursive = TRUE)
  write.csv(result$clean, file.path(out_dir, "clean_data.csv"), row.names = FALSE)
  write.csv(result$participants, file.path(out_dir, "participant_flags.csv"), row.names = FALSE)
  write.csv(result$log, file.path(out_dir, "exclusion_log.csv"), row.names = FALSE)
  invisible(out_dir)
}

# -----------------------------------------------------------------------------
# Analysis helpers
# -----------------------------------------------------------------------------

# Pashler's k (whole-display capacity). Hit and false-alarm rates of 0 or 1
# are adjusted to 1/(2n) or 1 - 1/(2n) so k stays finite.
pashler_k <- function(data) {
  bound <- function(p, n) pmin(pmax(p, 1 / (2 * n)), 1 - 1 / (2 * n))

  data %>%
    group_by(subjectID, shapeType, complexity, load, probeType) %>%
    summarise(p_correct = mean(acc), n = n(), .groups = "drop") %>%
    pivot_wider(names_from = probeType, values_from = c(p_correct, n)) %>%
    mutate(
      p_hit = bound(p_correct_change, n_change),
      p_fa  = bound(1 - p_correct_no_change, n_no_change),
      k     = load * (p_hit - p_fa) / (1 - p_fa)
    )
}

# Within-subject standard errors (Cousineau, 2005; Morey, 2008 correction).
within_subject_se <- function(data, dv, id, within) {
  dv <- rlang::ensym(dv); id <- rlang::ensym(id)
  n_cells <- data %>% distinct(across(all_of(within))) %>% nrow()
  correction <- sqrt(n_cells / (n_cells - 1))

  data %>%
    group_by(!!id) %>%
    mutate(.norm = !!dv - mean(!!dv) + mean(data[[rlang::as_string(dv)]])) %>%
    group_by(across(all_of(within))) %>%
    summarise(
      mean = mean(!!dv),
      n    = n(),
      se   = sd(.norm) / sqrt(n) * correction,
      .groups = "drop"
    )
}
