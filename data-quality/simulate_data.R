# =============================================================================
# simulate_data.R
# Creates a fake dataset with the same structure as the real experiment, so
# the pipeline can be run and inspected without sharing participant data.
#
# A few "problem" participants are planted on purpose (fast clickers and
# low-accuracy responders) so the quality checks have something to catch.
#
# Usage:  Rscript simulate_data.R
# =============================================================================

set.seed(2021)

n_good       <- 40
n_fast       <- 3   # click through without looking
n_inaccurate <- 3   # respond near chance even on the easiest trials

loads        <- 1:4
complexities <- 1:3
shape_types  <- c("symmetric", "asymmetric")
probe_types  <- c("change", "no_change")
reps         <- 4
n_blocks     <- 4

simulate_participant <- function(id, kind) {
  design <- expand.grid(load = loads, complexity = complexities,
                        shapeType = shape_types, probeType = probe_types,
                        rep = seq_len(reps), stringsAsFactors = FALSE)
  design <- design[sample(nrow(design)), ]
  n <- nrow(design)

  capacity <- rnorm(1, 2.6, 0.5)
  capacity <- capacity - 0.25 * (design$complexity - 1) +
              ifelse(design$shapeType == "symmetric", 0.3, 0)
  p_correct <- pmin(0.98, 0.5 + 0.5 * pmin(1, capacity / design$load))

  rt <- rlnorm(n, meanlog = log(750), sdlog = 0.35)
  # even good participants occasionally press too early (~2% of trials)
  slips <- runif(n) < 0.02
  rt[slips] <- runif(sum(slips), 80, 190)

  if (kind == "inaccurate") p_correct <- rep(0.55, n)
  if (kind == "fast") {
    p_correct <- rep(0.5, n)
    rt <- ifelse(runif(n) < 0.6, runif(n, 80, 190), rt)
  }

  practice <- data.frame(
    subjectID = id, trialType = "practice", blockNum = 0, trialNum = 1:6,
    load = 1, complexity = 1, shapeType = "asymmetric",
    probeType = rep(probe_types, 3),
    acc = rbinom(6, 1, 0.8), rt = round(rlnorm(6, log(900), 0.3))
  )

  test <- data.frame(
    subjectID = id, trialType = "test",
    blockNum  = ceiling(seq_len(n) / (n / n_blocks)),
    trialNum  = seq_len(n),
    load = design$load, complexity = design$complexity,
    shapeType = design$shapeType, probeType = design$probeType,
    acc = rbinom(n, 1, p_correct), rt = round(rt)
  )
  rbind(practice, test)
}

kinds <- c(rep("good", n_good), rep("fast", n_fast), rep("inaccurate", n_inaccurate))
ids   <- sprintf("SIM%03d", seq_along(kinds))

sim <- do.call(rbind, Map(simulate_participant, ids, sample(kinds)))
rownames(sim) <- NULL

dir.create("data", showWarnings = FALSE)
write.csv(sim, "data/simulated_raw_data.csv", row.names = FALSE)
cat("Wrote data/simulated_raw_data.csv:", nrow(sim), "rows,",
    length(unique(sim$subjectID)), "simulated participants\n")
