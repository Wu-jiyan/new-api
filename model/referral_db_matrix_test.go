package model

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// This file exercises the referral settlement on real MySQL and PostgreSQL
// instances (the SQLite matrix runs in TestMain). Point the environment at a
// disposable database and enable it explicitly:
//
//	REFERRAL_MYSQL_DSN='user:pass@tcp(127.0.0.1:33061)/newapi_test?charset=utf8mb4&parseTime=true'
//	REFERRAL_PG_DSN='postgres://user:pass@127.0.0.1:33062/newapi_test?sslmode=disable'
//
//	go test ./model -run TestReferralSettlementOnExternalDatabases
//
// The databases must be disposable: the test migrates and truncates users.
func TestReferralSettlementOnExternalDatabases(t *testing.T) {
	dsns := map[string]string{
		"mysql":    os.Getenv("REFERRAL_MYSQL_DSN"),
		"postgres": os.Getenv("REFERRAL_PG_DSN"),
	}
	for name, dsn := range dsns {
		if dsn == "" {
			t.Logf("skipping %s: DSN not set", name)
			continue
		}
		t.Run(name, func(t *testing.T) {
			runReferralMatrix(t, name, dsn)
		})
	}
}

func openMatrixDialector(name string, dsn string) gorm.Dialector {
	switch name {
	case "mysql":
		return mysql.Open(dsn)
	case "postgres":
		return postgres.Open(dsn)
	default:
		return nil
	}
}

func applyMatrixDatabaseTypes(name string) {
	switch name {
	case "mysql":
		common.SetDatabaseTypes(common.DatabaseTypeMySQL, common.DatabaseTypeMySQL)
	case "postgres":
		common.SetDatabaseTypes(common.DatabaseTypePostgreSQL, common.DatabaseTypePostgreSQL)
	default:
		common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	}
	initCol()
}

func runReferralMatrix(t *testing.T, name string, dsn string) {
	t.Helper()
	dialector := openMatrixDialector(name, dsn)
	require.NotNil(t, dialector, "unknown dialect %s", name)

	db, err := gorm.Open(dialector, &gorm.Config{})
	require.NoError(t, err, "open %s", name)

	oldDB, oldLogDB := DB, LOG_DB
	t.Cleanup(func() {
		DB, LOG_DB = oldDB, oldLogDB
		applyMatrixDatabaseTypes("sqlite")
		sqlDB, closeErr := db.DB()
		require.NoError(t, closeErr)
		_ = sqlDB.Close()
	})

	// Fresh migration, twice, to prove the new columns are added idempotently.
	require.NoError(t, db.AutoMigrate(&User{}), "first migration")
	require.NoError(t, db.AutoMigrate(&User{}), "second migration must not change the columns")

	DB, LOG_DB = db, db
	applyMatrixDatabaseTypes(name)

	inviter := User{Username: "matrix-inviter", Status: common.UserStatusEnabled, Group: "default", AffCode: "matrix-inviter"}
	require.NoError(t, DB.Create(&inviter).Error)
	consumer := User{
		Username:  "matrix-consumer",
		Status:    common.UserStatusEnabled,
		Group:     "default",
		AffCode:   "matrix-consumer",
		InviterId: inviter.Id,
	}
	require.NoError(t, DB.Create(&consumer).Error)

	setReferralProfitShare(t, true, 50, operation_setting.ReferralProfitShareDisplayVague)
	// 2509 quota of profit at 50% is 1254.5 quota.
	settleReferralCommission(consumer.Id, referralCommissionMicro(2509, 50))

	var after User
	require.NoError(t, DB.First(&after, inviter.Id).Error)
	assert.Equal(t, 1254, after.AffQuota, "whole quotas credited, fraction kept")
	assert.Equal(t, 1254, after.AffHistoryQuota)
	assert.Equal(t, 500000, after.AffShareRemainder)

	var invitee User
	require.NoError(t, DB.First(&invitee, consumer.Id).Error)
	assert.Equal(t, 1254, invitee.AffContributed)

	// The second settlement accumulates the remainder: 1254.5 + 1254.5 = 2509.
	settleReferralCommission(consumer.Id, referralCommissionMicro(2509, 50))
	require.NoError(t, DB.First(&after, inviter.Id).Error)
	assert.Equal(t, 2509, after.AffQuota)
	assert.Equal(t, 2509, after.AffHistoryQuota)
	assert.Zero(t, after.AffShareRemainder)
	require.NoError(t, DB.First(&invitee, consumer.Id).Error)
	assert.Equal(t, 2509, invitee.AffContributed)
}
