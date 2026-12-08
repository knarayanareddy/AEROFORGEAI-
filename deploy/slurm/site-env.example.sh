# Copy this to a private path on your cluster login environment, for example:
#   cp deploy/slurm/site-env.example.sh "$HOME/.config/aeroforge/slurm-env.sh"
# Edit the copy, then load it with:
#   source deploy/slurm/load-shell.sh "$HOME/.config/aeroforge/slurm-env.sh"
# Never put passwords, tokens, or private keys in this file.

# Site-specific module commands belong here if the cluster provides Environment
# Modules. Uncomment and replace the module name on the cluster:
# module load SU2/8.6.0

# Prefer the absolute path to the SU2 executable so a batch job can find it.
export SU2_CFD="/cluster/software/SU2/8.6.0/bin/SU2_CFD"

# Optional if Slurm or SU2 executables are not already on PATH. These paths are
# added by load-shell.sh and inherited by submit.sh.
# export SLURM_BIN_DIR="/cluster/slurm/bin"
# export SU2_BIN_DIR="/cluster/software/SU2/8.6.0/bin"

# Optional default case location. submit.sh still accepts --case-dir.
# export CASE_DIR="$HOME/aeroforge/build/su2-run"
