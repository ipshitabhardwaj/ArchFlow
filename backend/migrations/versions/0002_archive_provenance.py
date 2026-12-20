"""archive provenance columns

Revision ID: 0002
Revises: 0001
"""
from alembic import op
import sqlalchemy as sa

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('experiment_archives', sa.Column('trust', sa.String(length=24), server_default='client-submitted', nullable=False))
    op.add_column('experiment_archives', sa.Column('manifest_bound', sa.Boolean(), server_default='false', nullable=False))


def downgrade() -> None:
    op.drop_column('experiment_archives', 'manifest_bound')
    op.drop_column('experiment_archives', 'trust')
